# Phase 20 Plan 01 Summary: Interactive Sync Conflict Resolution Dialog (SYNC-04)

## Overview
Implemented `SYNC-04` by creating an interactive, Carbon-styled conflict resolution modal dialog (`src/ui/conflict-dialog.ts`) that presents side-by-side comparisons of local SQLite reading progress versus conflicting Syncthing state files (`*.sync-conflict-*`), and integrated explicit conflict resolution controls ("Keep Local", "Use Remote", "Merge Both") into the sync engine, book loading pipeline, and app sync flows.

## Tasks Completed

| Task | Description | Status | Commit |
|------|-------------|--------|--------|
| Task 1 | Create Carbon-styled conflict resolution dialog component | Completed | `4e9c8f6` |
| Task 2 | Wire interactive conflict resolution into sync engine and main flow | Completed | `721ce72` |

## Key Changes

### 1. Carbon-styled Conflict Dialog (`src/ui/conflict-dialog.ts`, `src/styles/app.css`)
- Implemented `createConflictDialog` and `showConflictDialog` adhering to Carbon Design System v11 dark theme tokens (`cds--modal`, `cds--modal-container`, `cds--modal-header`, `cds--modal-content`, `cds--modal-footer`, `cds--btn`).
- Side-by-side comparison displays:
  - Book title, MD5 hash, and conflicting filename.
  - Local vs Remote reading progress (token index and formatted percentage).
  - Local vs Remote last modified timestamp formatted as human-readable locale date/time.
  - Local vs Remote note and highlight counts.
  - Local vs Remote reading speeds (WPM).
- Three explicit resolution actions:
  - **"Keep Local"**: Overwrites remote conflict copies with local SQLite state, cleaning up conflict files.
  - **"Use Remote"**: Adopts remote conflict state and annotations, updating SQLite and cleaning up conflict files.
  - **"Merge Both"**: Executes Last-Write-Wins progress resolution and bidirectional annotation union, updating SQLite and cleaning up conflict files.
- Keyboard accessibility: Escape key dismisses modal and triggers cancellation, primary action button auto-focused on dialog mount.
- CSS classes with responsive side-by-side grid collapsing gracefully on narrow/mobile viewports.

### 2. Sync Engine & Application Wiring (`src/sync/conflicts.ts`, `src/sync/engine.ts`, `src/app/book-loader.ts`, `src/main.ts`)
- Added `getPendingConflict`: Scans transport for `*.sync-conflict-*` files without mutating state, parses remote conflict states and notes, and constructs structured comparison payload.
- Added `resolveInteractiveConflict`: Executes selected user strategy (`'keep-local'`, `'use-remote'`, `'merge-both'`), writes resolved state to transport, and cleans up conflict files via `deleteConflictFile` / `sync_delete`.
- Added `checkAndPromptConflicts`: Supports interactive prompter callbacks with automatic fallback to `'merge-both'`.
- Added `checkConflicts` method to `SyncEngine`.
- Wired into `loadDocumentBook` in `src/app/book-loader.ts`: On opening a book, checks for pending conflicts and triggers `context.onConflictPrompt` when available.
- Wired into `src/main.ts`: Connected `onConflictPrompt` to `showConflictDialog` during book load and sync pull, and exported `checkAndPromptActiveConflicts` for manual sync verification.
- Headless test accommodation: Added fallback for headless unit tests where no UI prompter is registered.

## Verification Results
- **Vitest Suite**: `npm test` -> 40 test files passed, 603 tests passed (including 10 conflict dialog tests and 20 conflict sync tests).
- **TypeScript**: `npm run typecheck` -> Clean (0 errors, strict `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` compliant).
- **Vite Build**: `npm run build` -> Clean (0 errors).

## Deviations
- Explicitly allowed `| undefined` on optional interface properties in `ConflictVersionInfo`, `ConflictDialogOptions`, and `PendingConflict` to satisfy `exactOptionalPropertyTypes: true`.
- In `src/app/book-loader.ts`, ensured base sync state during conflict resolution uses existing remote timestamp or `lastReadAt ?? 0` rather than `Date.now()`, preventing premature LWW preemption.

## Commits
1. `4e9c8f6`: `feat(phase-20): create Carbon-styled conflict resolution dialog component`
2. `721ce72`: `feat(phase-20): wire interactive conflict resolution into sync engine and main flow`
