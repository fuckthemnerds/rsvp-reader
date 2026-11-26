---
phase: 25-codebase-pruning-offline-fonts-spec-sync-ci
status: passed
verified_at: "2026-11-26"
requirements_verified: [CLEAN-01, CLEAN-02, CLEAN-03, CLEAN-04, CLEAN-05]
---

# Phase 25 Verification: Codebase Pruning, Offline Fonts, Spec Sync & CI

## Empirical Gate Summary

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (0 errors) |
| `npm run check` (`biome check --error-on-warnings src/ tests/`) | Passed (111 files checked, 0 errors, 0 warnings) |
| `npm run build && test ! -f dist/sql-wasm.wasm` | Passed (`dist/assets/index-DFnu55kC.js` = **230.10 kB** raw / **72.76 kB** gzip, 0 Rolldown warnings, `dist/sql-wasm.wasm` absent) |
| `npm run test:coverage` | Passed (47 files, 692 tests; `engine`: 94.88% stmts / 92.44% branch; `scraper`: 86.28% stmts / 77.64% branch; `storage`: 85.02% stmts / 69.56% branch; `sync`: 84.22% stmts / 72.05% branch) |
| `cd src-tauri && cargo test` | Passed (14 Rust unit tests, 0 failed) |
| `npm run test:jitter` (`scripts/verify-rsvp.cjs`) | Passed (`Variance (max-min): 0.0078` px, `ArrowUp` → `310 WPM`, `H` does not open Hub, `Escape` toggles Hub cleanly) |
| `npm run test:mobile` (`scripts/verify-mobile-rsvp.cjs`) | Passed across 4 viewports (390×844, 360×800, 844×390, 640×360; 0px horizontal overflow; pivot variance ≤ `0.0078px`; font variance `0.00px`) |

## Requirement Coverage

- **CLEAN-01** (`66f9055`): Deleted `src/scraper/browser-extension.ts` and `src/scraper/webview-clipper.ts`; moved `processWebClip` into `src/scraper/index.ts` with dynamic `../utils/md5` import (eliminating Rolldown's `INEFFECTIVE_DYNAMIC_IMPORT` warning); removed the browser `fetch()` CORS fallback, duplicate `check_android_intent` IPC invoke, `window.showDirectoryPicker` / `<input webkitdirectory>` fallbacks in `src/ui/sync-folder.ts`, `setMockDirectoryPicker`, `setMockPlatformDiagnostics`, `navigator.storage.estimate()`, and multi-transport duck-typing in `src/storage/dashboard.ts`. Updated corresponding unit tests cleanly.
- **CLEAN-02** (`4b3565f`): Removed `.prettierrc` and uninstalled `eslint` and `prettier` (`package.json`, `package-lock.json`); switched `lint`/`format`/`check` scripts to Biome; pruned `tauri-plugin-http`, `tauri-plugin-shell`, `tauri-plugin-opener`, `tauri-plugin-clipboard-manager`, `anyhow`, `url`, `greet`, and duplicate `check_android_intent` across `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`, `src-tauri/permissions/commands.toml`, and `src-tauri/capabilities/default.json` (preserving `"platforms": ["linux", "android"]`); deleted unused `iconEdit`/`iconPlay`..`iconSkipForward`, `PRESETS`, `applyPreset`, `createTypographyContent`, and redundant method aliases; deleted `public/fonts/iAWriterQuattroS-Bold.ttf`, `iAWriterQuattroS-BoldItalic.ttf`, and `public/sql-wasm.wasm`, adding `vite.config.ts` dev/preview middleware so `/sql-wasm.wasm` serves only in dev/preview while remaining absent from `dist/`.
- **CLEAN-03** (`80c50dc`): Trimmed `FONT_STACKS` and CSS font stacks to bundled `iA Writer Quattro` + `System Sans`, `System Serif`, and `System Mono` (verified by `tests/settings-persistence.test.ts`); verified zero external CDN font imports; synced `AGENTS.md`, `.planning/PROJECT.md`, and `docs/android-syncthing.md` to the streamlined Phase 14 UI, current `key-bindings.ts` input map, active scraper routes, and `nix-shell shell.nix` toolchain.
- **CLEAN-04** (`b959c9a`): Typed `foliate-js/epubcfi.js` cleanly in `src/types/foliate-js.d.ts`, updated `src/ingest/epub.ts`, added optional `transportImpl` to `SyncConfig` for `tests/sync/conflicts.test.ts`, and removed the unused `deleteAnnotation` import in `tests/sync/syncthing-wiring.test.ts` — reaching **0 Biome errors and 0 warnings** (`npm run check` across 111 files). Extracted the `VITEST` / `__RSVP_TEST_PROMPT__` global hook from `src/main.ts` into `setConflictPrompter` setup in `tests/sync/syncthing-wiring.test.ts`. Split `src/styles/app.css` into 9 ordered partials (`tokens.css`, `layout.css`, `controls.css`, `sidebar.css`, `pause-view.css`, `hub.css`, `mobile.css`, `notes.css`, `dialogs.css`).
- **CLEAN-05** (`6dbf900`): Moved `verify-rsvp.cjs` to `scripts/verify-rsvp.cjs` (`scripts/run-jitter-test.mjs` updated), removed hardcoded user Chromium paths in favor of portable `resolveChromiumExecutablePath()` in both `scripts/verify-rsvp.cjs` and `scripts/verify-mobile-rsvp.cjs`, fixed the false-positive `H` Hub assertion (verifying `H` stays in reader and `Escape` toggles Hub), added `src/scraper/**/*.ts` coverage thresholds in `vitest.config.ts`, and created `.github/workflows/ci.yml` (`frontend`, `rust`, and `e2e` jobs).
