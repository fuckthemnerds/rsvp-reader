# Phase 17 Plan 03: Syncthing Directory Picker, Lock Dialog & Multi-Monitor Font Clarity Summary

## Objective
Equip Syncthing folder selection with a directory picker dialog menu and a lock toggle guarded by a confirmation dialog in both the left sidebar and reading hub dashboard, and resolve text blurriness on standard-resolution monitors by enabling subpixel font rendering, optimizeLegibility, removing will-change transform layer rasterization, and adding text clarity controls.

## Tasks Completed

### Task 1: Syncthing directory picker & confirmation-guarded lock mechanism
- Implemented `pickSyncDirectory(doc)` helper in `src/ui/sidebar.ts` with Tauri plugin dialog / invoke support and web directory input fallback.
- Exported `showConfirmDialog` and `ConfirmDialogOptions` in `src/ui/sidebar.ts`, enabling reusable Carbon v11 confirmation dialogs with primary and danger action variants.
- Added "Browse..." button and "Lock/Unlock" button (with padlock icon and aria-label) to the Syncthing sync folder controls in both `src/ui/sidebar.ts` and `src/ui/hub-view.ts`.
- Guarded folder locking and unlocking with interactive `rsvp-confirm-dialog` modals confirming "Lock Syncthing Folder?" or "Unlock Syncthing Folder?".
- Persisted lock state in SQLite `app_settings` under `sync_folder_locked`. When locked, folder inputs, browse buttons, and save buttons are disabled.
- Styled `.rsvp-confirm-dialog__btn--primary` and sync controls in `src/styles/app.css` with Carbon v11 dark tokens and sharp 0px borders.
- Added comprehensive unit tests in `tests/ui/sidebar.test.ts` and `tests/ui/hub-view.test.ts` verifying browse folder updates, confirmation dialog workflows, and input lock disabling.
- Commit: `50ffca1`

### Task 2: Multi-monitor text clarity, subpixel font rendering, and clarity controls
- Replaced forced grayscale antialiasing (`-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;`) with subpixel font smoothing (`-webkit-font-smoothing: subpixel-antialiased; -moz-osx-font-smoothing: auto; text-rendering: optimizeLegibility; font-feature-settings: 'kern' 1; font-synthesis: none;`) in `src/styles/app.css` to preserve subpixel RGB hinting on 1080p and standard-resolution monitors.
- Added `.font-smoothing-subpixel`, `.font-smoothing-antialiased`, and `.font-smoothing-auto` CSS utility classes.
- Removed unconditional `will-change: transform;` from `.rsvp-viewport__grid` in `src/ui/viewport.ts` to eliminate GPU compositing texture blur while keeping `backface-visibility: hidden;` and exact horizontal reticle alignment.
- Added `image-rendering: -webkit-optimize-contrast;` and `text-rendering: optimizeLegibility;` to character spans.
- Added "TEXT CLARITY & RENDERING" control group with "Text Clarity" dropdown in `src/ui/typography.ts`, allowing users on multi-monitor setups to switch between "Subpixel (Crisp for 1080p / Standard DPI)", "Grayscale (HiDPI / Retina)", and "System Auto", persisted in SQLite `app_settings` (`text_clarity`).
- Added contract tests in `tests/viewport.test.ts` and UI tests in `tests/ui/viewport.test.ts` verifying will-change elimination, contrast optimization, and clarity switching.
- Commit: `13e16c4`

## Verification Evidence
- Vitest suite: All 551 tests passing across 37 test files (`npm test`).
- Typecheck: `npm run typecheck` (`tsc --noEmit`) clean with 0 errors.

## Deviations
None.
