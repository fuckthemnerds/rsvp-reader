# AGENTS.md — rsvp-reader

Cross-platform RSVP (Rapid Serial Visual Presentation) speed reader: Linux Wayland (AMD + NVIDIA)
and Android (Tauri v2). One codebase.

**Status: Working implementation. Vitest + Rust + Playwright suites passing; Nix-based Rust/Cargo + Node toolchain available.**
Tooling pinned (`typescript@7.0.2`, `vite@8.3.4`, `vitest@5.0.5`, `@biomejs/biome@2.6.3`). Full application code implemented
across `src/` (engine, UI, ingest, storage, sync, scraper) and verified against Playwright jitter/mobile and Vitest/Cargo suites.
Everything below is the locked product/architecture spec handed down by the user. Treat it as the source of truth, not as
suggestions to be re-litigated.

---

## Commands

Package manager is **npm** (pinned via `"packageManager": "npm@11.19.0"`). Bun is available on the host
and fine as a script runner, but do not let it create a second lockfile or a second `node_modules/`.
All Node/npm/Cargo commands must run inside `nix-shell shell.nix` when not already in a Nix shell.

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server (serves `sql-wasm.wasm` from `node_modules` in dev only) |
| `npm run build` | `tsc --noEmit` then `vite build` — typecheck gates the build |
| `npm run typecheck` | strict TS, `noEmit` |
| `npm run lint` | `biome lint --error-on-warnings src/ tests/` |
| `npm run format` | `biome format --write src/ tests/` |
| `npm run check` | `biome check --error-on-warnings src/ tests/` |
| `npm test` | Vitest single run (`tests/**/*.test.ts`) |
| `npm run test:coverage` | Vitest run with v8 coverage thresholds (`engine`, `storage`, `sync`, `scraper`) |
| `npm run test:watch` | Vitest watch |
| `npm run test:rust` | Run `cargo test` inside `nix-shell shell.nix` (do NOT call from inside an outer `nix-shell`) |
| `npm run test:jitter` | Playwright desktop anti-jitter + keyboard toggle E2E gate (`scripts/run-jitter-test.mjs` → `scripts/verify-rsvp.cjs`) |
| `npm run test:mobile` | Playwright mobile responsive + anti-jitter E2E gate (`scripts/run-mobile-test.mjs` → `scripts/verify-mobile-rsvp.cjs`) |
| `npm run android:init` | Initialize Tauri v2 Android Gradle project (`src-tauri/gen/android/`) |
| `npm run android:patch` | Apply tracked `ShareIntentPlugin.kt`, `AndroidManifest.xml`, and ProGuard rules idempotently (`scripts/patch-android-project.mjs`) |
| `npm run android:build` | Patch Android project and build APK/AAB (`npx tauri android build`) |

`tsconfig.json` is deliberately strict: `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`,
and `exactOptionalPropertyTypes` are on. Token/chunk code indexes arrays constantly, so handle `undefined` explicitly.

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

## CI & release

There are no GitHub Actions workflows (`.github/workflows/` was removed); verification and releases run locally via `scripts/build-release.mjs` (`npm run release`, outputs to gitignored `release-out/`):

- The script fails unless the version matches across `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `nix/package.nix`.
- Linux (`--linux` / `release:linux`): builds frontend + Tauri binary (`build:tauri`, `--no-bundle`), packages `rsvp-reader-v<version>-x86_64-linux.tar.gz` (the prebuilt binary the Nix package fetches), and writes its SRI hash to `nix/release.json` — commit that file with the release.
- Android (`--android` / `release:android`): re-execs inside `nix develop` for the SDK if needed, runs `android:init` when `src-tauri/gen/android/` is absent plus `android:patch`, builds the ARM64 APK (3 retries for Maven 429s), then zipaligns and signs (`rsvp-reader-v<version>-android-arm64.apk`). Signing env is local: `ANDROID_KEYSTORE_PATH` (or `ANDROID_KEYSTORE_BASE64`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`; `ANDROID_KEY_PASSWORD` falls back to the keystore password. No signing env = hard failure, never a silent unsigned APK.
- Publish manually: push `main` + tag `v<version>`, create the GitHub Release, and upload `release-out/*` (tarball, APK, `SHA256SUMS.txt`).
- `.deb`/`.AppImage` bundles are not published; `tauri.conf.json` still lists them as local `npx tauri build` targets.

---

## Stack decision (locked)

**Tauri v2 + TypeScript + Vite.** Fork of `sami-29/speeedy` (MIT, TypeScript PWA) as the engine base.

- Rust backend: Syncthing directory-scoped sync I/O (`sync_*` + `set_sync_root`), atomic export writer (`write_export_file`), native HTTP scraping (`fetch_url`), streaming 10 MB MD5 (`hash_file_md5`), GPU/Wayland diagnostics, Android Share Intents.
- TS layer: `foliate-js` (EPUB), `PDF.js` + `Tesseract.js` (PDF), imperative DOM UI (Carbon v11 Gray 100 dark theme), RSVP viewport.
- Target: Linux Wayland (AMD + NVIDIA) and Android via Tauri v2 only (browser/PWA target dropped).
- Storage & Sync: SQLite (`tauri-plugin-sql` with WAL mode) replaces IndexedDB; Syncthing local folder is the sole sync transport.
- Flutter/Dart is the *secondary* path only. Do not start Flutter work unless the user reopens it.
- Why not split-native (GTK4 + Compose): <20% code reuse and shared TS reading engine across Linux & Android.

**Licensing: application code is GPL-2.0-or-later (see `LICENSE` and `THIRD_PARTY_NOTICES.md` for the dependency audit).** Speeedy (MIT) is the engine base; bundled font `iA Writer Quattro` is SIL OFL 1.1.
Ember and Foliate are GPL-3.0 — study them for ideas, never copy code into this tree.

---

## Locked product decisions (do not change without the user)

1. **Multi-word chunk geometry** — highlight is changeable; the streamlined UI exposes `ORP` and `Bionic+ORP` (using phrase-center pivot on multi-word chunks).
2. **Chunk boundaries** — split early at punctuation and paragraph boundaries, always.
3. **PDF ingestion** — selectable text primary path, OCR fallback for scanned pages.
4. **Web scraping scope** — native URL/article extraction + direct text paste + Android Share Intent.
5. **WPM controls** — steps of 10, direct numeric entry, configurable custom Default Starting WPM (persisted in SQLite).
6. **Wayland GPU** — two AMD machines, one of them also NVIDIA.
7. **Cross-device sync** — include it, server-free via Syncthing local folder (`<md5>.json` + `<md5>.notes.json`).
8. **Dual reading mode** — full-page chapter context on pause, behind a toggle switch ("Show on Pause").

---

## Engine math — implement exactly, do not "clean up"

### Tokenizer
- Use `Intl.Segmenter`, **not** `split(' ')`. Needs Latin, Cyrillic, Arabic, Hebrew, CJK boundaries.
- Per-token metadata: char length, syllable count, trailing punctuation type, paragraph-end flag,
  and the source locator (EPUB CFI **or** PDF char offset **or** web clip offset).

### Chunk builder
- Engine supports `C ∈ {1,2,3,4,5,6,7}` words per chunk; the streamlined HUD exposes `1–4` words via the chunk-size popover picker (keyboard `[` / `]`).
- **Punctuation & paragraph stop is mandatory:** if token *i* ends a sentence (`. ! ? :`), a clause (`, ; —`),
  a line break, or a paragraph (`paragraphEnd`), the chunk closes right after token *i* even when it holds fewer than `C` words.
- Max char width `L_max ≈ 28` chars (3-word chunk on a phone viewport) so long words never overflow.

### ORP pivot & highlight modes
For total trimmed char length `L`, zero-based pivot index `P`:

| L | P |
|---|---|
| 1 | 0 |
| 2–5 | 1 |
| 6–9 | 2 |
| 10–13 | 3 |
| ≥14 | `⌊0.30 × L⌋` |

Engine (`src/engine/orp.ts`) supports all five selectable modes (Basic ORP, Phrase-Center ORP, Bionic prefix `+200` weight on leading 35% of letters, Hybrid ORP+Bionic, Uniform Clean).
In the streamlined UI (`controls-bar.ts`), users toggle between **ORP** (`orp`) and **Bionic+ORP** (`bionic`), with multi-word chunks using phrase-center pivot math while keeping the single pivot cell centered on the reticle.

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
- `+`/`-` buttons, `Up`/`Down`/`W`/`S`/`K`/`J`, mouse wheel → **±10 WPM**.
- Tap/click the WPM readout → numeric input, any integer **50–1500**.
- Typography & Display settings: "Default Starting WPM", initialized to **300** (persisted in SQLite `app_settings`).

---

## Rendering anti-jitter & playback chrome (easy to break)

Active chunk lives in a **three-column grid locked to the vertical reticle line**:
left column right-aligns pre-pivot substring, center cell holds the single ORP pivot character at a
fixed coordinate, right column left-aligns post-pivot. This stops sub-pixel horizontal movement (`≤0.05px` Playwright gate) with proportional fonts. Do not collapse it into one centered `<span>`.

While actively reading (`body.is-reading`), chrome (`.top-bar`, `.controls-wrapper`, `.rsvp-pause-cue`) and dimmed context lines (`.rsvp-context-lines`) are hidden so only the RSVP reticle word remains on stage; desktop pointer hover over top/bottom bars still reveals chrome.

---

## Ingestion pipelines

**EPUB / e-book.** `foliate-js` + `fflate` for DRM-free EPUB, MOBI, AZW3, FB2 (run inside Web Worker with main-thread DOM fallback when `DOMParser` is unavailable). Run real **DOMPurify with script execution disabled** over chapter HTML *before* parsing — e-book files are untrusted input. Record EPUB CFI per paragraph. Divide book into 1,500-byte virtual locations for progress %.

**PDF — dual path.**
- *Selectable (default)*: Web Worker runs PDF.js, extracts text items with 2D coords + font size.
  Spatial normalizer: drop repeating headers/footers/page numbers in the **top 6% or bottom 6%** of the
  page box; group lines and detect vertical whitespace gutters using horizontal `[x, x+width]` spans on 2/3-column pages without splitting indented single-column lines; rejoin line-end hyphen splits; insert paragraph breaks on vertical line spacing.
- *Scanned fallback*: if a page has a raster image and **< 15 selectable characters**, flag it scanned.
  Render to offscreen canvas at **300 DPI**, feed lazy-loaded Tesseract.js WASM worker, scale 300-DPI bboxes back to 72-DPI page geometry before running through the *same* spatial normalizer, and cache results.

**Web & text clipping — active Tauri routes (all funnel through DOMPurify + Mozilla Readability):**
1. Direct URL paste bar → native Rust HTTP `fetch_url` (with `curl -fsL` fallback).
2. Direct plain-text paste → HTML-escaped `<p>` ingestion without network calls.
3. Android `ACTION_SEND` (`text/plain`, EPUB, PDF) & `ACTION_VIEW` (EPUB, PDF, text) intents via Kotlin `ShareIntentPlugin.kt` (`get_initial_shared_intent`, `get_initial_shared_text`, `read_shared_file`, runtime `shared-intent` event) + CLI `--shared-text` / `--share` / URL / file arguments. See [android-build.md](docs/android-build.md).
*(The unwired iframe WebView clipper and browser-extension scaffolding were removed.)*

---

## Sync engine (server-free by design)

- On import, hash **MD5 of the first 10,000,000 bytes** → `foliate:<md5>`.
- Per book write `<md5>.json` (**must stay under 15 KB / 15,360 bytes**) + `<md5>.notes.json` (LWW + `deletedAt` tombstones).
- Transport: Syncthing local synced folder via canonicalized `sync_*` Rust commands (`set_sync_root` scoping, atomic temp+`sync_all`+rename writes). Push on pause/exit (`onCloseRequested`); pull/merge on open with interactive `*.sync-conflict-*` dialog resolution.
- Any change pushing a `<md5>.json` state file over 15 KB is a bug, not a config problem.

---

## Linux Wayland runtime — the two traps

1. **`tauri-bundler >= 2.10.0` is a hard floor.** Older bundlers hardcode `GDK_BACKEND=x11` in AppImages
   and throw `EGL_BAD_PARAMETER` on newer AMD Mesa drivers. Keep `.deb` `libgtk-3-0` dependency and `configure_gsettings_environment()`.
2. **`src-tauri/capabilities/default.json` must list `"linux"` and `"android"` in its `platforms` array.**
   A missing entry makes Tauri v2 filesystem/SQL/dialog commands **fail silently with no error message.**

**NVIDIA guard (Rust `main`, before `tauri::Builder` initializes WebKitGTK):**
- Detect NVIDIA driver via `/proc/driver/nvidia/version` existing, or GLX/EGL renderer reporting NVIDIA
  while `WAYLAND_DISPLAY` is set.
- If detected **and** on Wayland → set `__NV_DISABLE_EXPLICIT_SYNC=1`. Prevents
  *Wayland Protocol Error 71* crashes with proprietary NVIDIA on WebKitGTK > 2.44, with no loss of
  hardware rendering.
- Expose `--disable-dmabuf` flag → `WEBKIT_DISABLE_DMABUF_RENDERER=1`; if EGL display creation fails,
  the startup wrapper retries with it so the app never dies on launch.
- Pure-AMD sessions must be left completely untouched (full DMABUF accel, no XWayland).

---

## Input map (matches `src/ui/key-bindings.ts`, `src/ui/touch.ts`, `src/ui/controls.ts`)

| Action | Desktop / Linux Wayland | Touch / Android |
|---|---|---|
| Play/Pause | `Space`, click viewport, hold-to-read | tap center, optional hold |
| WPM ±10 | `ArrowUp`/`ArrowDown`, `W`/`S`, `K`/`J`, wheel, click badge to type (50–1500) | swipe up/down, tap badge to type |
| Chunk size (1–4) | `[` decrease, `]` increase, chunk pill popover | tap chunk pill |
| Highlight mode (`ORP` / `Bionic`) | mode pill button in bottom HUD | tap mode pill |
| Scrub | `ArrowLeft`/`ArrowRight`, `A`/`D`, `H`/`L` | swipe L/R, transport arrows |
| Restart paragraph | `R` | — |
| Full-page chapter context / Pause view | `V`, `F`, Top-bar / HUD context button (`Show on Pause` switch) | context button / `Show on Pause` switch |
| Navigation sidebar | `M`, top-bar menu button | top-bar menu button |
| Quick Highlight / Note | `B` (highlight), `N` (note) | chapter text selection toolbar |
| Back / Hub Dashboard | `Escape` (closes menu → context → sidebar → toggles Dashboard Hub) | sidebar Dashboard item / close |

**Show-on-Pause switch (decision 8):** ON → pausing reveals the surrounding chapter/article in place with
the active word highlighted; users can scroll, read neighbors, select text to highlight/note, or tap any word to jump RSVP position. OFF → pausing keeps the clean RSVP stage with only the pause cue.

---

## Typography studio

Offline-first font options: bundled **`iA Writer Quattro`** (SIL OFL 1.1, variable + static regular/italic in `public/fonts/`) plus honest system stacks (**`System Sans`**, **`System Serif`**, **`System Mono`**) and local `.ttf`/`.otf`/`.woff2` import. Weight is a **continuous `font-variation-settings` slider 300→800 in steps of 25**. Includes font size (12–120px), letter spacing, ORP reticle offset (-40..+40px), 1–3 dimmed context lines (opacity `0.22`, hidden while reading), **Default Starting WPM** (300), **Irlen overlays** (`none`, `peach`, `mint`, `parchment`), and **Text Clarity** (`subpixel`, `antialiased`, `auto`) on Carbon v11 Gray 100 dark theme — all persisted in SQLite `app_settings`.

---

## Local environment caveat

Verified on this machine: `node v24.22.3`, `npm 11.19.1`, `bun 1.4.5`, `git 2.56.1`.
System-wide `node`, `npm`, `npx`, `cargo`, and `rustc` are provided via `nix-shell shell.nix` (the Tauri CLI comes from the npm devDependency via `npx tauri`):
- Run TS/Node/Biome commands via `nix-shell shell.nix --run "npm run ..."`
- Run Rust tests via `nix-shell shell.nix --run "cd src-tauri && cargo test"` (or `npm run test:rust` from a plain shell — **never** nest `nix-shell` inside `nix-shell`).
- Playwright E2E uses system Chromium/Helium or `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, falling back to Playwright's bundled Chromium.

Bun (`1.4.5`) also exists here. npm owns the lockfile; bun may run scripts, never install.
