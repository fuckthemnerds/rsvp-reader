# Phase 21 Plan 02 Summary: In-App Native Dialogs (UI-06)

## Overview
Implemented `UI-06` by establishing a unified Carbon v11 Promise-based in-app dialog system (`src/ui/dialog.ts`) and removing all browser native dialogs (`window.confirm`, `window.alert`, `window.prompt`) across the entire frontend codebase. All dialogs now render with Carbon dark theme styling, high contrast tokens, keyboard traps, and full accessible ARIA semantics.

## Tasks Completed

| Task | Description | Status | Commit |
|------|-------------|--------|--------|
| Task 1 | Implement unified in-app Carbon dialog system and unit tests | Completed | `f3ddcb0` |
| Task 2 | Eliminate all browser dialogs across the UI | Completed | `62d6025` |

## Key Changes

### 1. In-App Carbon Dialog System (`src/ui/dialog.ts`, `src/styles/app.css`)
- Implemented `showConfirmDialog(targetOrOptions, maybeOptions): Promise<boolean>`:
  - Destructive danger variant (`variant: "danger"`) with danger button styling and default focus on the cancel button to prevent accidental deletions.
  - Primary variant with default focus on the confirm button.
  - Backdrop dismissal, `Escape` key cancellation, and `Enter` confirmation.
  - Full backward-compatibility with `options.onConfirm` and `options.onCancel`.
- Implemented `showAlertDialog(targetOrOptions, maybeOptions): Promise<void>`:
  - Accessible `role="alertdialog"` with support for `variant: "info" | "warning" | "error"`.
  - Dismissal via OK button, `Enter`, or `Escape`.
- Implemented `showPromptDialog(targetOrOptions, maybeOptions): Promise<string | null>`:
  - Accessible text input modal with autofocus, auto-select, `Enter` submission, and `Escape` cancellation.
  - Styled with Carbon dark field tokens (`--cds-field-01`, `--cds-border-strong`, `--cds-focus`).
- Added focus trapping (`trapFocus`) cycling through active focusable elements with Tab and Shift+Tab.
- Added active dialog replacement to automatically cancel and dismiss any previously active dialog cleanly.

### 2. Elimination of Native Browser Dialogs
- **Book Deletion**:
  - `src/ui/hub-view.ts`: Replaced `window.confirm` with `showConfirmDialog(container, { title: "Remove Book", ..., variant: "danger" })`.
  - `src/ui/library-drawer.ts`: Replaced `window.confirm` with `showConfirmDialog(element, { title: "Delete Book", ..., variant: "danger" })`.
- **Error Alerts & Notifications**:
  - `src/app/book-loader.ts`: Replaced `alert()` on file ingestion failure, import error, and URL clip error with `showAlertDialog`.
  - `src/ui/library-drawer.ts`: Replaced `alert()` on backup export failure, backup restore success, and restore failure with `showAlertDialog`.
  - `src/ui/typography.ts`: Replaced `alert()` on custom font load failure with `showAlertDialog`.
- **Text Prompt**:
  - `src/ui/sidebar.ts`: Replaced `window.prompt` directory fallback with `showPromptDialog`. Re-exported `ConfirmDialogOptions`, `showConfirmDialog`, and `showPromptDialog` from `src/ui/dialog.ts`.

### 3. Unit Test Coverage
- `tests/ui/dialog.test.ts`: Added 16 tests covering all dialog types, focus management, keyboard handling, and concurrent dialog replacement.
- `tests/ui/hub-view.test.ts`: Added test verifying in-app confirmation modal for book deletion.
- `tests/ui/sidebar.test.ts`: Added test verifying `pickSyncDirectory` fallback to `showPromptDialog`.

## Verification Results
- `git grep -E '(confirm|alert|prompt)\(' src/`: 0 matches found.
- `npm run typecheck`: Passed with 0 errors.
- `npm run lint`: Checked 95 files with 0 errors.
- `npm test`: All 42 test files and 629 Vitest tests passed.

## Commits
1. `f3ddcb0`: `feat(phase-21): implement unified in-app Carbon dialog system and unit tests`
2. `62d6025`: `feat(phase-21): eliminate all browser dialogs across the UI`
