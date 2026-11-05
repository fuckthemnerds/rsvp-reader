# Phase 16 Plan 01 Summary: Browser Artifacts Removal, Syncthing Sole Transport, and CSS Lint Fix

## Objective
Remove browser/PWA artifacts (`manifest.webmanifest`, `sw.js`, HTML registrations), eliminate dead sync transports (WebDAV and Google Drive), remove web-fallback `localStorage` branches from `LocalSyncTransport`, fix the CSS duplicate `font-weight` declaration in `app.css` for Biome lint compliance, configure the automated jitter test script, and update `AGENTS.md` to reflect the Tauri-only architecture.

## Tasks Completed

1. **Task 1: Remove PWA artifacts and update AGENTS.md**
   - Deleted `public/manifest.webmanifest` and `public/sw.js`.
   - Removed `<link rel="manifest">` and the service worker registration `<script>` block from `index.html`.
   - Updated `AGENTS.md` to reflect Tauri v2 only (Linux Wayland + Android), removed references to shipping an offline PWA, documented SQLite storage and Syncthing as the sole sync transport.
   - Commit: `0e24b74 feat(phase-16): remove PWA artifacts and update AGENTS.md`

2. **Task 2: Remove WebDAV and Google Drive transports; strip localStorage from LocalSyncTransport**
   - Deleted `src/sync/webdav.ts`, `src/sync/gdrive.ts`, and `tests/sync/gdrive.test.ts`.
   - Simplified `SyncTransport` in `src/sync/types.ts` to `{ readonly kind: 'local'; readonly path: string }`.
   - Removed dead re-exports from `src/sync/index.ts`.
   - Stripped all `localStorage` fallback logic from `src/sync/local.ts`; added support for returning `{ ok: false, error: { kind: 'io-error', reason: 'Tauri IPC not available' } }` when Tauri invoke is unavailable, and added mock invoke support for clean unit testing without `localStorage`.
   - Updated `src/sync/engine.ts` to only use local transport and fixed `sync_write` parameter key from `contents` to `content`.
   - Updated `src/storage/dashboard.ts` and associated UI tests in `tests/dashboard.test.ts` and `tests/ui/hub-view.test.ts` to expect only `'local'` transport.
   - Commit: `8f536b3 feat(phase-16): remove WebDAV and GDrive transports and strip localStorage`

3. **Task 3: Fix CSS lint error in app.css and add jitter test runner script**
   - Removed redundant `font-weight: 700 !important;` declaration on `.rsvp-viewport__char--bionic, .rsvp-viewport__ch--bionic` in `src/styles/app.css`.
   - Created `scripts/run-jitter-test.mjs` to launch `npx vite --port 5173`, wait for responsiveness, spawn `node verify-rsvp.cjs`, and clean up child processes.
   - Added `"test:jitter": "node scripts/run-jitter-test.mjs"` to `package.json`.
   - Commit: `bf13199 feat(phase-16): fix CSS duplicate font-weight and add jitter test runner`

## Verification Evidence
- `test ! -f public/manifest.webmanifest && test ! -f public/sw.js`: Passed (files removed).
- `grep "manifest" index.html` / `grep "serviceWorker" index.html`: Exit code 1 (clean HTML).
- `test ! -f src/sync/webdav.ts && test ! -f src/sync/gdrive.ts`: Passed (files removed).
- `npx biome lint --diagnostic-level=error src/ tests/`: 0 errors.
- `npm run typecheck`: Strict TypeScript passed with 0 errors.
- `npm test`: 32 test files, 509 tests passed.

## Deviations Applied
- Updated `src/sync/engine.ts` to remove dead `WebDavSyncTransport` and `GoogleDriveSyncTransport` imports and cases so that `tsc --noEmit` compiles cleanly.
- Updated `tests/dashboard.test.ts` and `tests/ui/hub-view.test.ts` to reflect the removal of `webdav` and `gdrive` transport kinds in `fetchDashboardData`.
- Fixed IPC write parameter in `src/sync/local.ts` (`content` instead of `contents`).
