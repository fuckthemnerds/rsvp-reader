# Phase 12 Plan 01: Dedicated Hub & Integrated Reader Routing Summary

**Phase:** 12-dedicated-hub-integrated-reader  
**Plan:** 01  
**Status:** Complete  
**Date:** 2026-10-26  

## Objective

Build the dedicated Reading Hub & Dashboard full-page view and integrate view routing to cleanly separate reading management from the active RSVP speed reader canvas.

## Key Deliverables

1. **`src/ui/hub-view.ts`**:
   - `createHubView(doc, options): HubViewHandle` implementing Carbon v11 dashboard standards.
   - Header with brand badge ("RSVP SPEED"), title "Reading Hub & Dashboard", sync status pill (transport and status indicators), and "Continue Reading" button linked to active document title.
   - 4-card KPI summary grid displaying Total Reading Time, Total Words Read, Average WPM, and Peak WPM using dashboard formatting utilities.
   - Library & Progress section featuring an intake bar (.epub, .pdf, .txt file import, web URL clipping), book cards with progress bar and percent, "Read" action, and "Delete" action.
   - Reading Velocity & Recent Sessions section displaying reverse-chronological session history (date, duration, words read, calculated WPM).
   - Sync & Storage Health monitoring card with active transport details, connection state, manual "Sync Now" trigger, and storage quota/usage monitor.

2. **`src/styles/app.css`**:
   - Carbon v11 layout styling for `.rsvp-hub-view`, `.rsvp-hub-container`, `.rsvp-hub-header`, `.rsvp-hub-kpis`, `.rsvp-hub-books-grid`, `.rsvp-hub-sessions-table`, `.rsvp-hub-health-grid`, and `.rsvp-top-hub-btn`.
   - Responsive rules for mobile viewports (`max-width: 640px`).

3. **`src/main.ts`**:
   - Two-way view router (`activeView: 'hub' | 'reader'`) via `setView(view)`.
   - Top-bar "Hub" button (`.rsvp-top-hub-btn`) positioned next to navigation menu for one-click navigation to the hub.
   - Keyboard shortcuts: `H` (when paused) and `Escape` switch between Reader and Hub views.
   - Direct integration with `fetchDashboardData(syncEngine)` and book ingestion pipelines.
   - Sidebar "Reading Hub & Dashboard" menu item now triggers `setView('hub')`.

4. **`tests/ui/hub-view.test.ts`**:
   - 8 unit and component tests verifying header rendering, KPI formatting, book cards progress and selection, file imports, web URL clipping, reverse chronological session history, sync triggering, and show/hide visibility state.

## Verification

- `npm test -- tests/ui/hub-view.test.ts`: 8/8 tests passed.
- `npm test`: All 27 test files passed (446/446 tests passing).
- `npx tsc --noEmit`: Strict TypeScript compiles with 0 errors.
- `npm run build`: Production bundle built successfully in 276ms.

## Commits

- `264b315`: `feat(phase-12): create createHubView component and styles`
- `9dbb85a`: `feat(phase-12): wire two-way view routing in main.ts and add component tests`
