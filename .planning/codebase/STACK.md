# Technology Stack

**Analysis Date:** 2026-10-25

## Languages

**Primary:**
- TypeScript (ES2022 target, strict) - `src/` and `tests/` (engine, ingest, scraper, storage, sync, ui, utils)
- Rust (edition 2024, `rust-version = "1.90"`) - Tauri shell in `src-tauri/src/` (`main.rs`, `lib.rs`)

**Secondary:**
- HTML/CSS - `index.html`, `src/styles/app.css`
- Nix - `flake.nix`, `shell.nix`
- Android manifest XML - `src-tauri/android/AndroidManifest.xml`

## Runtime

**Environment:**
- Browser / Tauri v2 webview (WebKitGTK on Linux, system WebView on Android) for the frontend
- Node.js >=22 for dev/build/test (`package.json` `engines`)
- Rust toolchain 1.90+ required for Tauri builds (not installed on this host; `src-tauri/target/` exists from a prior build)

**Package Manager:**
- npm 11.19.0 (pinned via `"packageManager": "npm@11.19.0"`)
- Lockfile: `package-lock.json` present (118 KB). Bun 1.4.2 is available on host as a script runner only — must not create a second lockfile or `node_modules`.

## Frameworks

**Core:**
- Tauri v2 (`tauri = "2"`, resolved 2.12.4 in `src-tauri/Cargo.lock`) - desktop/Android shell, filesystem, HTTP, shell, dialog, clipboard, opener plugins
- Vite 8.3.4 - dev server + bundler (`vite.config.ts`)
- (No UI framework) - all DOM built imperatively in `src/main.ts` and `src/ui/*`

**Testing:**
- Vitest 5.0.5 - two projects: `engine` (node env) and `ingest` (jsdom env) in `vitest.config.ts`
- jsdom 30.1.3 - DOM environment for ingest/scraper tests
- Playwright 1.64.1 - jitter gate via `verify-rsvp.cjs` (no Playwright config committed; script launches Chromium manually)

**Build/Dev:**
- TypeScript 7.0.2 - typecheck gates build (`tsc --noEmit` then `vite build`)
- commitlint 21.2.3 + `@commitlint/config-conventional` - conventional commits via `.githooks/commit-msg`
- `scripts/install-git-hooks.mjs` - activates `core.hooksPath` on `npm run prepare`

## Key Dependencies

**Critical (runtime, all MIT/Apache per licensing rule):**
- `foliate-js` ^1.0.1 - EPUB/MOBI/AZW3/FB2 parser (`src/ingest/epub.ts`)
- `pdfjs-dist` ^6.4.299 - PDF text extraction + rendering (`src/ingest/pdf.ts`)
- `tesseract.js` ^7.0.0 - OCR for scanned PDF pages (`src/ingest/ocr.ts`)
- `@mozilla/readability` ^0.5.0 - article extraction for web clips (`src/scraper/readability.ts`)
- `dompurify` ^3.4.17 - HTML sanitization of untrusted EPUB/web input (`src/ingest/epub.ts`, `src/scraper/readability.ts`)
- `fflate` ^0.8.3 - zip extraction for EPUB (`src/ingest/epub.ts`)

**Infrastructure (Rust):**
- `tauri-plugin-fs`, `tauri-plugin-http`, `tauri-plugin-shell`, `tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri-plugin-clipboard-manager`, `tauri-plugin-log`
- `reqwest` 0.12 (rustls-tls), `tokio` 1.40, `serde`/`serde_json`, `md5` 0.7, `anyhow`, `url` 2.5

**Dev:**
- `@tauri-apps/api` ^2.12.4 - Tauri JS bridge (dynamic import in `src/scraper/index.ts`, `src/sync/local.ts`)
- `@types/jsdom` ^30.0.0

## Configuration

**Environment:**
- No `.env` files present in the repo (verified via glob; only existence noted per security rule)
- Secrets location: none committed; no environment-variable configuration required for the app itself (server-free by design)

**Build:**
- `tsconfig.json` - strict mode, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `isolatedModules`, `noImplicitOverride`
- `vite.config.ts` - two Vitest projects (engine/node, ingest/jsdom)
- `src-tauri/tauri.conf.json` - product `rsvp-reader`, bundle targets `deb` + `appimage`, CSP with `unsafe-inline`/`unsafe-eval` for dev
- `src-tauri/capabilities/default.json` - platforms `["linux", "android"]`, broad fs/http/shell/dialog permissions
- `flake.nix` / `shell.nix` - Nix dev shell (WebKitGTK 4.1, GTK4, Android SDK/NDK 26.1.10909125, JDK, mesa)
- `commitlint.config.mjs` - extends `@commitlint/config-conventional`

## Platform Requirements

**Development:**
- Node >=22, npm 11.19.0
- For Tauri: Rust 1.90+, pkg-config, WebKitGTK 4.1, GTK4, and (for Android) Android SDK/NDK + JDK — provided by `flake.nix`
- Linux host verified: node v24.21.0, npm 11.19.0, bun 1.4.2, git 2.55.0. `cargo`/`rustc`/`tauri` are NOT installed on this host

**Production:**
- Linux Wayland (AMD + NVIDIA) - primary desktop target (`.deb`/`.AppImage`)
- Android APK - Share Intent + file association for EPUB/PDF (`AndroidManifest.xml`)
- Browser PWA - installable offline via `public/manifest.webmanifest` + `public/sw.js`

---
*Stack analysis: 2026-10-25*
