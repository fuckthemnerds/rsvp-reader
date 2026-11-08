# AGENTS.md — rsvp-reader

Cross-platform RSVP (Rapid Serial Visual Presentation) speed reader: Linux Wayland (AMD + NVIDIA)
and Android (Tauri v2). One codebase.

**Status: Brownfield implementation. 17+ phases completed, 560+ tests passing, Nix-based Rust/Cargo toolchain available.**
Tooling pinned (`typescript@7.0.2`, `vite@8.3.4`, `vitest@5.0.5`, `@biomejs/biome@2.6.3`). Full application code implemented
across `src/` (engine, UI, ingest, storage, sync, scraper) and verified against Playwright jitter and Vitest suites.
Everything below is the locked product/architecture spec handed down by the user. Treat it as the
source of truth, not as suggestions to be re-litigated.

---

## Commands

Package manager is **npm** (pinned via `"packageManager": "npm@11.19.0"`). Bun is available on the host
and fine as a script runner, but do not let it create a second lockfile or a second `node_modules/`.

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | `tsc --noEmit` then `vite build` — typecheck gates the build |
| `npm run typecheck` | strict TS, `noEmit` |
| `npm test` | Vitest single run (`tests/**/*.test.ts`) |
| `npm run test:watch` | Vitest watch |

`npm test` passes with no test files (`passWithNoTests: true`) — green means "nothing failing", not
"Phase 1 gate met". Phase 1 gate is real Vitest coverage of chunking, punctuation stops, ORP math,
and both WPM input paths.

`tsconfig.json` is deliberately strict: `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`
are on. Token/chunk code indexes arrays constantly, so expect to handle `undefined` explicitly.

---

## Commits

[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/), **machine-enforced**:

```
<type>[optional scope]: <description>

[optional body]

[optional footers]
```

A tracked `commit-msg` hook rejects non-conforming messages. It lives in `.githooks/`, not
`.git/hooks/`, and `npm run prepare` points `core.hooksPath` at it — so run `npm install` after a
fresh clone or the hook is inert. Bypass only with `git commit --no-verify` (state why in the body).

Types in use: `feat`, `fix`, `refactor`, `perf`, `test`, `build`, `docs`, `chore`. Use a noun scope
when the change is confined to one area, e.g. `feat(engine):` / `chore(deps):`. Breaking changes use
`!` after the scope **and** a `BREAKING CHANGE:` footer. `feat` → minor, `fix` → patch.

One logical change per commit — the spec's whole value is machine-readable history.

---

## Stack decision (locked)

**Tauri v2 + TypeScript + Vite.** Fork of `sami-29/speeedy` (MIT, TypeScript PWA) as the engine base.

- Rust backend: filesystem access, native HTTP scraping, GPU driver detection, Android Share Intents.
- TS layer: `foliate-js` (EPUB), `PDF.js` + `Tesseract.js` (PDF), RSVP viewport.
- Target: Linux Wayland (AMD + NVIDIA) and Android via Tauri v2 only (browser/PWA target dropped in Phase 16).
- Storage & Sync: SQLite (`tauri-plugin-sql`) replaces IndexedDB; Syncthing local folder is the sole sync transport (Phase 16).
- Flutter/Dart is the *secondary* path only. Do not start Flutter work unless the user reopens it.
- Why not split-native (GTK4 + Compose): <20% code reuse and shared TS reading engine across Linux & Android.

**Licensing hard rule: MIT/Apache deps only.** Speeedy, foliate-js, fflate, DOMPurify, PDF.js are safe.
Ember and Foliate are GPL-3.0 — study them for ideas, never copy code into this tree.

---

## Locked product decisions (do not change without the user)

1. **Multi-word chunk geometry** — highlight is changeable, basic RSVP ORP is default.
2. **Chunk boundaries** — split early at punctuation, always.
3. **PDF ingestion** — selectable text primary path, OCR fallback for scanned pages.
4. **Web scraping scope** — capture whatever is displayed on screen.
5. **WPM controls** — steps of 10, direct numeric entry, configurable custom default.
6. **Wayland GPU** — two AMD machines, one of them also NVIDIA.
7. **Cross-device sync** — include it, but keep it server-free and low-maintenance.
8. **Dual reading mode** — full-page context on pause, behind a toggle switch.

---

## Engine math — implement exactly, do not "clean up"

### Tokenizer
- Use `Intl.Segmenter`, **not** `split(' ')`. Needs Latin, Cyrillic, Arabic, Hebrew, CJK boundaries.
- Per-token metadata: char length, syllable count, trailing punctuation type, paragraph-end flag,
  and the source locator (EPUB CFI **or** PDF char offset).

### Chunk builder
- `C ∈ {1,2,3,4,5,6,7}` words per chunk, user-selected.
- **Punctuation stop is mandatory:** if token *i* ends a sentence (`. ! ? :`), a clause (`, ; —`),
  or a line break, the chunk closes right after token *i* even when it holds fewer than `C` words.
- Max char width `L_max ≈ 28` chars (3-word chunk on a phone viewport) so long words never overflow.

### ORP pivot (default highlight mode)
For total trimmed char length `L`, zero-based pivot index `P`:

| L | P |
|---|---|
| 1 | 0 |
| 2–5 | 1 |
| 6–9 | 2 |
| 10–13 | 3 |
| ≥14 | `⌊0.30 × L⌋` |

Five selectable highlight modes: Basic ORP (default; multi-word chunks anchor on ORP of the *first*
content word), Phrase-Center ORP (apply `P(L)` to combined chunk length, shift if it lands on a space),
Bionic prefix (bold +200 weight on leading 35% of letters), Hybrid ORP+Bionic, Uniform Clean.

### Cadence controller
```
T_base  = (60000 / W) × n_chunk        // ms
T_frame = T_base × R(k) × (1 + α·max(0, L_avg − 6) + β_punct + γ_para)
```
| Term | Value | Meaning |
|---|---|---|
| `α` long word | `0.08` per char above 6 | extra decode time |
| `β_punct` clause (`,` `;` `—`) | `+0.50` | 1.5× micro-pause |
| `β_punct` sentence (`.` `!` `?`) | `+1.10` | 2.1× consolidation pause |
| `γ_para` | `+1.50` | 2.5× paragraph breath |
| `R(k)`, k∈[1,10] | linear `1.60 → 1.00` | 37% slow start after every pause |

### Speed controls
- `+`/`-` buttons, Up/Down arrows, mouse wheel → exactly **±10 WPM**.
- Tap the WPM readout → numeric input, any integer **50–1500**.
- Settings: "Default Starting WPM", initialized to **300**.

---

## Rendering anti-jitter (easy to break)

Active chunk lives in a **three-column flex grid locked to the vertical reticle line**:
left column right-aligns pre-pivot substring, center cell holds the single ORP pivot character at a
fixed coordinate, right column left-aligns post-pivot. This is what stops sub-pixel horizontal
movement of the pivot letter with proportional fonts. Do not collapse it into one centered `<span>`.

---

## Ingestion pipelines

**EPUB / e-book.** `foliate-js` + `fflate` for DRM-free EPUB, MOBI, AZW3, FB2. Run **DOMPurify with
script execution disabled** over chapter HTML *before* the parser walks it — e-book files are untrusted
input. Record the exact EPUB CFI per paragraph. Divide book into 1,500-byte virtual locations for
progress % and time-remaining.

**PDF — dual path.**
- *Selectable (default)*: Web Worker runs PDF.js, extracts text items with 2D coords + font size.
  Spatial normalizer: drop repeating headers/footers/page numbers in the **top 6% or bottom 6%** of the
  page box; detect vertical whitespace gutters on 2/3-column pages and sort top-to-bottom down the left
  column before the right one; rejoin line-end hyphen splits; insert paragraph breaks on vertical line spacing.
- *Scanned fallback*: if a page has a raster image and **< 15 selectable characters**, flag it scanned.
  Render to offscreen canvas at **300 DPI**, feed lazy-loaded Tesseract.js WASM worker (system
  `tesseract` CLI on Linux if installed), run output through the *same* spatial normalizer, cache the
  result so OCR runs once per scanned PDF.

**Web scraping — four intake routes, all funnel through Mozilla Readability before tokenizing:**
1. Browser extension / bookmarklet DOM clipper — reads live `document.body.innerHTML` from the active
   rendered tab (model on Stutter). This is how SPAs and logged-in/paywalled pages get captured.
2. In-app WebView clipper for Linux desktop + Android (model on Readest "From Web Browser").
3. Android `ACTION_SEND` intent filter for `text/plain` — highlighted text or URL shared from the browser.
4. Direct URL paste bar → native Rust HTTP fetch.

---

## Sync engine (server-free by design)

- On import, hash **MD5 of the first 10,000,000 bytes** → `foliate:<md5>`.
- Per book write `<md5>.json`, **must stay under 15 KB**: token index, CFI *or* PDF page/word offset,
  per-book custom WPM, bookmarks, last-modified timestamp.
- Transport: local synced folder (Syncthing). Upload on pause/close; on open compare timestamps and jump.
- Any change pushing a state file over 15 KB is a bug, not a config problem.

---

## Linux Wayland runtime — the two traps

1. **`tauri-bundler >= 2.10.0` is a hard floor.** Older bundlers hardcode `GDK_BACKEND=x11` in AppImages
   and throw `EGL_BAD_PARAMETER` on newer AMD Mesa drivers. Pin/assert this version.
2. **`src-tauri/capabilities/default.json` must list `"linux"` and `"android"` in its `platforms` array.**
   A missing entry makes Tauri v2 filesystem/HTTP commands **fail silently with no error message.**
   This is the #1 cause of "nothing happens" bugs in this stack.

**NVIDIA guard (Rust `main`, before `tauri::Builder` initializes WebKitGTK):**
- Detect NVIDIA driver via `/proc/driver/nvidia/version` existing, or EGL renderer reporting NVIDIA
  while `WAYLAND_DISPLAY` is set.
- If detected **and** on Wayland → set `__NV_DISABLE_EXPLICIT_SYNC=1`. Prevents
  *Wayland Protocol Error 71* crashes with proprietary NVIDIA on WebKitGTK > 2.44, with no loss of
  hardware rendering.
- Expose `--disable-dmabuf` flag → `WEBKIT_DISABLE_DMABUF_RENDERER=1`; if EGL display creation fails,
  the startup wrapper retries with it so the app never dies on launch.
- Pure-AMD sessions must be left completely untouched (full DMABUF accel, no XWayland).

---

## Input map

| Action | Linux Wayland | Android |
|---|---|---|
| Play/Pause | `Space`, click viewport, hold-to-read | tap center, optional hold |
| WPM ±10 | `Up`/`Down`, wheel, click readout to type | swipe up/down, tap badge to type |
| Chunk size 1–7 | `[` decrease, `]` increase | tap quick-pill |
| Highlight mode | `H` or Typography drawer | tap highlight icon |
| Scrub | `Left`/`Right` per sentence or chunk | swipe L/R, double-tap edges |
| Restart paragraph | `R` | triple-tap left |
| Page-on-pause toggle | top-bar switch or `V` anytime | switch or expand icon |
| Focus mode | `F` fullscreen, auto-hide cursor | immersive fullscreen, optional DND |

**Page-on-pause switch (decision 8):** ON → pausing reveals the surrounding chapter/article in place with
the active word highlighted; you can scroll, read neighbors, or tap any word to jump the RSVP position
there. OFF → pausing keeps the clean RSVP box. `V` / page icon still peeks manually when OFF.

---

## Typography studio

Bundled offline families: **Merriweather, C059, Inglobal, Inter, JetBrains Mono, OpenDyslexic**, plus
local `.ttf`/`.otf`/`.woff2` import. Weight is a **continuous `font-variation-settings` slider 300→800 in
steps of 25** — not a regular/bold toggle. Plus font size, letter spacing, ORP reticle offset, 1–3 dimmed
context lines (opacity `0.22`), 8 presets (Pure Dark OLED, Warm Espresso, Solarized Dark/Light, Sepia
Paper, E-Ink High Contrast, Nord, Gruvbox), custom color pickers, Irlen overlays (Peach, Mint, Parchment).

---

## Phase plan and verification gates

| Phase | Deliverable | Gate |
|---|---|---|
| 1 | RSVP engine: Segmenter tokenizer, chunker, ORP modes, WPM controls | Vitest 100%: 1–7 word chunks, punctuation stops, ORP math, numeric + step WPM |
| 2 | EPUB + dual-mode PDF pipeline, IndexedDB library | 500-page EPUB and selectable 2-column PDF import < 1.5 s; scanned PDF page OCRs accurately |
| 3 | Anti-jitter viewport, font-weight slider, themes, pause-view switch (PWA RC) | Playwright: **zero** horizontal pixel jitter on the ORP reticle; pause-toggle toggles cleanly |
| 4 | Tauri v2 wrapper + all 4 scraper routes | 20 displayed web pages incl. dynamic + logged-in → clean chapters, no ad clutter |
| 5 | AMD/NVIDIA Wayland builds, Android APK w/ file assoc + Share Intent | Native Wayland on both Linux machines; Android Share intent works |
| 6 | MD5 hashing, `<md5>.json` sync, analytics, backup export | WebDriverIO: sub-second progress sync across both Linux machines and phone |

Phases 1–3 are pure TS and runnable without Rust. Phases 4–6 need the Tauri CLI.

---

## Local environment caveat

Verified on this machine: `node v24.21.0`, `npm 11.19.0`, `bun 1.4.2`, `git 2.55.0`.
While system-wide `cargo`, `rustc`, and `tauri` are not globally on `PATH`, a complete Rust toolchain
is available via `nix-shell shell.nix`. Rust tests can be run on this host via `npm run test:rust`.
Native bundle packaging and Android packaging can be executed using `nix-shell shell.nix --run "cargo tauri build"`.

Bun (`1.4.2`) also exists here. npm owns the lockfile; bun may run scripts, never install.