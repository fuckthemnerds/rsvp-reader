# Phase 10: Full Hub Dashboard — Research

## Summary

The reader tracks reading sessions in `src/storage/analytics.ts` and books in `src/storage/db.ts`, and coordinates cloud/local sync via `src/sync/engine.ts`. However, there is currently no visual dashboard where a user can inspect their overall reading statistics, velocity trends, individual book completion progress, sync status with manual retry/trigger, or local storage health.

Phase 10 introduces a unified **Full Hub Dashboard** combining:
1. **Reading Analytics**: Total reading time, total words read, average & peak WPM, session count, reading velocity, and a history table of recent sessions.
2. **Library Progress**: All books in IndexedDB with current reading progress (percentage, current position, last read date, and a one-click button to resume reading that book).
3. **Sync & Storage Health**: Active sync transport (Local, WebDAV, Google Drive), connection status (idle, syncing, success, error), last sync timestamp, manual "Sync Now" button, and storage health metrics (session count vs 200 cap, total books, and estimated storage quota via `navigator.storage.estimate`).

## Architecture & Integration Points

### 1. Data Layer (`src/storage/dashboard.ts`)
- Imports `getReadingStats` from `src/storage/analytics.ts`.
- Imports `listBooks`, `getProgress` from `src/storage/db.ts`.
- Accepts or queries `SyncEngine` (`getStatus()`, `retry()`, `flush()`).
- Queries `navigator.storage.estimate()` if supported in the browser/WebKitGTK environment.
- Calculates per-book progress percentage:
  `progressPercent = (progress.chunkIndex / totalChunks) * 100` (or paragraph-based).
- Formats durations (`2h 15m`, `45s`), word counts (`14,250 words`), and speeds (`420 WPM`).

### 2. UI Component (`src/ui/dashboard.ts`)
- Follows existing IBM Carbon v11 design patterns found in `src/ui/library-drawer.ts`, `src/ui/pause-view.ts`, and `src/ui/typography.ts`.
- Implements a modal / sliding panel with tabs or sections:
  - **Overview / KPI Cards**: 4 top KPI cards (Total Time, Words Read, Avg WPM, Books in Progress).
  - **Reading Velocity & Sessions**: Velocity indicator + scrollable list of recent sessions.
  - **Library Reading Progress**: List of books with visual progress bars and quick "Read" buttons.
  - **Sync & Storage**: Current transport badge, status indicator, "Sync Now" action, and storage quota bar.
- Keyboard accessible: Esc to close, Tab navigation, accessible ARIA labels.

### 3. App Integration (`src/main.ts`)
- Add `iconDashboard()` (Carbon 20px Analytics / Dashboard glyph) to `src/ui/icons.ts`.
- Add Dashboard button to `topBarRight` in `src/main.ts`.
- Register keyboard shortcut: `D` toggles the dashboard (when not typing in an input).
- Wire `onSelectBook` to switch active reading material in `main.ts`.
- Wire `onTriggerSync` to trigger `syncEngine.flush()`.

## Testing Strategy
- Unit tests (`tests/dashboard.test.ts`):
  - Formatter helpers (`formatDuration`, `formatWords`, `formatSpeed`).
  - Data aggregation with empty storage vs multiple sessions.
  - Per-book progress calculation.
  - Storage estimation fallback when `navigator.storage` is undefined.
- UI tests (`tests/ui/dashboard.test.ts`):
  - Dashboard DOM creation and ARIA attributes.
  - Tab navigation / card rendering.
  - Callback firing for book selection and sync trigger.
  - Open, close, and refresh lifecycle.

## Risks & Mitigations
- **Context/Long Tasks**: Loading dashboard data must be asynchronous and fast (<50ms). Data is read from localStorage and IndexedDB read-only transactions.
- **Strict TypeScript**: `noUncheckedIndexedAccess` requires careful optional indexing when computing max/peak sessions and formatting lists.
- **Zero Viewport Jitter Impact**: The dashboard is a modal overlay; when open, the reader is paused so it never interferes with active RSVP reticle positioning.
